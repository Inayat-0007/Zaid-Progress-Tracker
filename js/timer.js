class PomodoroTimer {
  constructor(appState) {
    this.appState = appState;
    this.duration = 25 * 60; // default 25 minutes
    this.remaining = this.duration;
    this.isRunning = false;
    this.isPaused = false;
    this.isBreak = false;
    this.intervalId = null;
    this.sessionsCompleted = 0;
    this.totalStudiedSeconds = 0; // Tracks actual study time
    this.startTime = null; // Used for accurate background tracking
    this.expectedEndTime = null;
    
    this.onTick = null; 
    this.onComplete = null; 
    this.onStateChange = null;
    
    // Audio context for sound generation
    this.audioCtx = null;
    
    // Bind methods
    this.tick = this.tick.bind(this);
  }

  // Timer controls
  start(durationMinutes = null) {
    if (durationMinutes) {
      this.duration = durationMinutes * 60;
      this.remaining = this.duration;
    }
    
    this.isRunning = true;
    this.isPaused = false;
    this.startTime = Date.now();
    this.expectedEndTime = this.startTime + (this.remaining * 1000);
    
    if (this.intervalId) clearInterval(this.intervalId);
    // Use a slightly shorter interval to ensure we don't skip seconds due to setTimeout drift
    this.intervalId = setInterval(this.tick, 500);
    
    this._notifyStateChange();
    this.playSound('tick'); // Start indicator
  }

  pause() {
    if (!this.isRunning) return;
    this.isPaused = true;
    this.isRunning = false;
    
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    
    // Update accumulated study time if it was a study session
    if (!this.isBreak && this.startTime) {
       const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
       this.totalStudiedSeconds += elapsed;
    }
    this.startTime = null;
    this._notifyStateChange();
  }

  resume() {
    if (!this.isPaused) return;
    this.isRunning = true;
    this.isPaused = false;
    this.startTime = Date.now();
    this.expectedEndTime = this.startTime + (this.remaining * 1000);
    
    this.intervalId = setInterval(this.tick, 500);
    this._notifyStateChange();
  }

  reset() {
    this.pause();
    this.remaining = this.duration;
    this.isBreak = false;
    this.totalStudiedSeconds = 0;
    this._notifyStateChange();
    if (this.onTick) this.onTick(this.remaining, this.totalStudiedSeconds);
  }

  stop() {
    this.pause();
    // Log whatever time was accumulated
    this._logStudyTime();
    
    this.remaining = this.duration;
    this.isBreak = false;
    this.totalStudiedSeconds = 0;
    
    this._notifyStateChange();
    if (this.onTick) this.onTick(this.remaining, this.totalStudiedSeconds);
  }

  tick() {
    if (!this.isRunning || this.isPaused) return;

    const now = Date.now();
    // Calculate remaining based on wall clock to handle background tab throttling
    const newRemaining = Math.max(0, Math.ceil((this.expectedEndTime - now) / 1000));
    
    if (newRemaining !== this.remaining) {
        this.remaining = newRemaining;
        
        // Calculate total studied time up to now dynamically
        let currentTotal = this.totalStudiedSeconds;
        if (!this.isBreak && this.startTime) {
            currentTotal += Math.floor((now - this.startTime) / 1000);
        }

        if (this.onTick) this.onTick(this.remaining, currentTotal);
        
        // Optional subtle tick sound every second (can be annoying, disabling by default)
        // if (this.remaining % 60 === 0) this.playSound('tick'); 
    }

    if (this.remaining <= 0) {
      this.completeSession();
    }
  }

  completeSession() {
    this.pause(); // clears interval, updates totalStudiedSeconds
    
    if (!this.isBreak) {
      this.sessionsCompleted++;
      this._logStudyTime();
      this.playSound('complete');
      
      if (this.onComplete) this.onComplete('study');
      
      // Auto transition logic
      this.isBreak = true;
      // Long break every 4 sessions
      const breakMinutes = (this.sessionsCompleted % 4 === 0) ? 15 : 5;
      this.duration = breakMinutes * 60;
      this.remaining = this.duration;
      
    } else {
      // Break finished
      this.playSound('break');
      if (this.onComplete) this.onComplete('break');
      this.isBreak = false;
      this.duration = 25 * 60; // back to default study
      this.remaining = this.duration;
    }
    
    this._notifyStateChange();
    if (this.onTick) this.onTick(this.remaining, this.totalStudiedSeconds);
  }
  
  _logStudyTime() {
     if (this.totalStudiedSeconds > 0 && this.appState) {
         const minutes = Math.round(this.totalStudiedSeconds / 60);
         if (minutes > 0) {
             // Assuming appState has a way to log minutes today
             if(this.appState.logMinutes) {
                 this.appState.logMinutes(minutes);
             } else {
                 this.appState.totalMinutesStudied = (this.appState.totalMinutesStudied || 0) + minutes;
                 if(this.appState.save) this.appState.save();
             }
         }
         // Reset accumulator after logging
         this.totalStudiedSeconds = 0; 
     }
  }

  // Presets
  setPreset(preset) {
    this.pause();
    this.isBreak = false;
    let studyMin = 25;
    
    switch (preset) {
      case 'pomodoro': studyMin = 25; break;
      case 'long': studyMin = 45; break;
      case 'marathon': studyMin = 60; break;
      case 'custom': 
        studyMin = this.appState?.settings?.customTimerMinutes || 25; 
        break;
    }
    
    this.duration = studyMin * 60;
    this.remaining = this.duration;
    this._notifyStateChange();
    if (this.onTick) this.onTick(this.remaining, this.totalStudiedSeconds);
  }

  // Audio feedback using Web Audio API
  playSound(type) {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      
      if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume();
      }

      const osc = this.audioCtx.createOscillator();
      const gainNode = this.audioCtx.createGain();
      
      osc.connect(gainNode);
      gainNode.connect(this.audioCtx.destination);
      
      const now = this.audioCtx.currentTime;

      if (type === 'tick') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.exponentialRampToValueAtTime(10, now + 0.1);
        gainNode.gain.setValueAtTime(0.1, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
      } else if (type === 'complete') {
        // Pleasant chime for study complete
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.2); // E5
        osc.frequency.setValueAtTime(783.99, now + 0.4); // G5
        
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(0.5, now + 0.1);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 1.5);
        
        osc.start(now);
        osc.stop(now + 1.5);
      } else if (type === 'break') {
        // Relaxing tone for break complete
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now); // A4
        osc.frequency.linearRampToValueAtTime(349.23, now + 0.5); // F4
        
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(0.3, now + 0.2);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 1.0);
        
        osc.start(now);
        osc.stop(now + 1.0);
      }
    } catch (e) {
      console.warn("Audio feedback failed:", e);
    }
  }

  // Utility
  formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  getProgress() {
    return 1 - (this.remaining / this.duration);
  }

  getState() {
    return {
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      isBreak: this.isBreak,
      remaining: this.remaining,
      duration: this.duration,
      totalStudiedSeconds: this.totalStudiedSeconds,
      progress: this.getProgress(),
      sessionsCompleted: this.sessionsCompleted
    };
  }
  
  _notifyStateChange() {
      if (this.onStateChange) {
          this.onStateChange(this.getState());
      }
  }

  destroy() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
    if (this.audioCtx) {
        this.audioCtx.close();
    }
  }
}

window.PomodoroTimer = PomodoroTimer;
