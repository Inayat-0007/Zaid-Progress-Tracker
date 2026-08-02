class TrashManager {
  constructor(appState) {
    this.appState = appState;
    if (!this.appState.state.trash) {
      this.appState.state.trash = [];
    }
    this.autoCleanup();
  }

  moveToTrash(type, originalId, name, data, parentId = null) {
    try {
      const trashId = window.Validator.generateId('trash');
      const item = {
        id: trashId,
        type,
        originalId,
        parentId,
        name,
        data,
        deletedAt: Date.now()
      };
      
      this.appState.state.trash.push(item);
      this.appState.saveState();
      this.appState.emit('item-trashed', { trashId, type, name });
      
      return trashId;
    } catch (error) {
      console.error('Error in moveToTrash:', error);
      return null;
    }
  }

  restore(trashId) {
    try {
      const index = this.appState.state.trash.findIndex(item => item.id === trashId);
      if (index === -1) return null;
      
      const item = this.appState.state.trash[index];
      this.appState.state.trash.splice(index, 1);
      this.appState.saveState();
      
      this.appState.emit('item-restored', { type: item.type, originalId: item.originalId, data: item.data });
      return item;
    } catch (error) {
      console.error('Error in restore:', error);
      return null;
    }
  }

  permanentDelete(trashId) {
    try {
      const index = this.appState.state.trash.findIndex(item => item.id === trashId);
      if (index === -1) return false;
      
      this.appState.state.trash.splice(index, 1);
      this.appState.saveState();
      return true;
    } catch (error) {
      console.error('Error in permanentDelete:', error);
      return false;
    }
  }

  emptyTrash() {
    try {
      const count = this.appState.state.trash.length;
      this.appState.state.trash = [];
      this.appState.saveState();
      this.appState.emit('show-toast', { message: 'Trash emptied', type: 'info' });
      return count;
    } catch (error) {
      console.error('Error in emptyTrash:', error);
      return 0;
    }
  }

  getItems(typeFilter = null) {
    try {
      let items = this.appState.state.trash;
      if (typeFilter) {
        items = items.filter(item => item.type === typeFilter);
      }
      return [...items].sort((a, b) => b.deletedAt - a.deletedAt);
    } catch (error) {
      console.error('Error in getItems:', error);
      return [];
    }
  }

  getCount(typeFilter = null) {
    try {
      if (typeFilter) {
        return this.appState.state.trash.filter(item => item.type === typeFilter).length;
      }
      return this.appState.state.trash.length;
    } catch (error) {
      console.error('Error in getCount:', error);
      return 0;
    }
  }

  searchTrash(query) {
    try {
      if (!query) return [];
      const lowerQuery = query.toLowerCase();
      
      return this.appState.state.trash.filter(item => {
        const matchName = item.name && item.name.toLowerCase().includes(lowerQuery);
        let matchData = false;
        if (item.data) {
          try {
             matchData = JSON.stringify(item.data).toLowerCase().includes(lowerQuery);
          } catch (e) {
             // Ignore stringify errors
          }
        }
        return matchName || matchData;
      });
    } catch (error) {
      console.error('Error in searchTrash:', error);
      return [];
    }
  }

  bulkRestore(trashIds) {
    try {
      let restoredCount = 0;
      for (const trashId of trashIds) {
        const index = this.appState.state.trash.findIndex(item => item.id === trashId);
        if (index !== -1) {
          const item = this.appState.state.trash[index];
          this.appState.state.trash.splice(index, 1);
          this.appState.emit('item-restored', { type: item.type, originalId: item.originalId, data: item.data });
          restoredCount++;
        }
      }
      
      if (restoredCount > 0) {
        this.appState.saveState();
      }
      return restoredCount;
    } catch (error) {
      console.error('Error in bulkRestore:', error);
      return 0;
    }
  }

  bulkDelete(trashIds) {
    try {
      let deletedCount = 0;
      for (const trashId of trashIds) {
        const index = this.appState.state.trash.findIndex(item => item.id === trashId);
        if (index !== -1) {
          this.appState.state.trash.splice(index, 1);
          deletedCount++;
        }
      }
      
      if (deletedCount > 0) {
        this.appState.saveState();
      }
      return deletedCount;
    } catch (error) {
      console.error('Error in bulkDelete:', error);
      return 0;
    }
  }

  autoCleanup() {
    try {
      let removedCount = 0;
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      const now = Date.now();
      
      const initialLength = this.appState.state.trash.length;
      
      // Remove older than 30 days
      this.appState.state.trash = this.appState.state.trash.filter(item => {
        return (now - item.deletedAt) <= thirtyDaysMs;
      });
      
      // If still > 100 items, remove oldest
      if (this.appState.state.trash.length > 100) {
        this.appState.state.trash.sort((a, b) => b.deletedAt - a.deletedAt);
        this.appState.state.trash = this.appState.state.trash.slice(0, 100);
      }
      
      removedCount = initialLength - this.appState.state.trash.length;
      
      if (removedCount > 0) {
        this.appState.saveState();
        console.log(`Trash auto-cleanup: removed ${removedCount} old items.`);
      }
    } catch (error) {
      console.error('Error in autoCleanup:', error);
    }
  }
}

window.TrashManager = TrashManager;
