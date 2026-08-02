class AIService {
  constructor(appState) {
    this.appState = appState;
    this.baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';
    this.conversationHistory = [];
  }

  // API Key management
  setApiKey(key) {
    this.appState.settings = this.appState.settings || {};
    this.appState.settings.geminiApiKey = key;
    this.appState.save(); // Assuming appState has a save method
  }

  getApiKey() {
    return this.appState.settings?.geminiApiKey || '';
  }

  isConfigured() {
    return !!this.getApiKey();
  }

  async validateApiKey() {
    if (!this.isConfigured()) return false;
    
    try {
      const response = await fetch(`${this.baseUrl}?key=${this.getApiKey()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Hello, respond with exactly "OK"' }] }]
        })
      });

      return response.ok;
    } catch (error) {
      console.error('API Validation Error:', error);
      return false;
    }
  }

  // Core AI methods
  async generateContent(prompt, options = {}) {
    if (!this.isConfigured()) {
      return this.handleOfflineFallback(options.fallbackMethod, options.fallbackArgs);
    }

    try {
      const response = await fetch(`${this.baseUrl}?key=${this.getApiKey()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1024,
          }
        })
      });

      if (!response.ok) {
        throw new Error(`API Error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      
      if (!text) {
        throw new Error('Invalid response structure from API');
      }

      return this.formatResponse(text);
    } catch (error) {
      console.warn('AI Generation Failed, falling back to offline mode:', error);
      return this.handleOfflineFallback(options.fallbackMethod, options.fallbackArgs);
    }
  }

  handleOfflineFallback(methodName, args = []) {
    if (typeof this[methodName] === 'function') {
      return this[methodName](...args);
    }
    return `<div class="error-message">Offline Mode: Cannot generate content right now. Please configure your API key or check your connection.</div>`;
  }

  // === Feature Methods ===
  
  async explainTopic(topicName, courseName) {
    const prompt = `You are a helpful AI tutor for a PGDM (Post Graduate Diploma in Management) student. 
    Explain the topic "${topicName}" from the course "${courseName}".
    
    Provide the explanation in the following structured format using Markdown:
    ### Definition
    (A simple, concise definition)
    
    ### Key Points
    - (Bullet list of 3-5 key concepts)
    
    ### Real-world Case Study Example
    (A brief example related to a real business scenario)
    
    ### Memory Tip / Mnemonic
    (A short tip to remember the core concept)
    
    Keep it clear, academic but accessible.`;

    return this.generateContent(prompt, {
      fallbackMethod: 'offlineExplainTopic',
      fallbackArgs: [topicName, courseName]
    });
  }

  async generateQuiz(courseName, unitName, topics) {
    const prompt = `Generate a 5-question multiple choice quiz for a PGDM student on the following topics from the course "${courseName}", Unit "${unitName}": ${topics.join(', ')}.
    
    Format the output as a JSON array containing 5 objects. Do NOT use markdown code blocks, just raw JSON.
    Each object MUST have:
    - "question": The question text
    - "options": An array of exactly 4 string options
    - "correctAnswer": The 0-based index of the correct option (0, 1, 2, or 3)
    - "explanation": A brief explanation of why it is correct`;

    const rawResponse = await this.generateContent(prompt, {
      fallbackMethod: 'offlineGenerateQuiz',
      fallbackArgs: [courseName, unitName]
    });

    try {
      // Strip markdown if it returned any
      const jsonStr = rawResponse.replace(/```json/g, '').replace(/```/g, '').trim();
      return JSON.parse(jsonStr);
    } catch (e) {
      console.error("Failed to parse quiz JSON", e);
      return this.offlineGenerateQuiz(courseName, unitName);
    }
  }

  async generateStudySchedule(remainingTopics, examDate, hoursPerDay) {
    const prompt = `Create a study schedule for a PGDM student. 
    Remaining Topics: ${remainingTopics.join(', ')}
    Exam Date: ${examDate}
    Hours available per day: ${hoursPerDay}
    
    Please provide a day-by-day plan prioritizing topics. Include revision days if time permits.
    Format the response using Markdown with clear headings for each day.`;

    return this.generateContent(prompt, {
      fallbackMethod: 'offlineGenerateSchedule',
      fallbackArgs: [remainingTopics, examDate, hoursPerDay]
    });
  }

  async askQuestion(question) {
    this.conversationHistory.push(`Student: ${question}`);
    
    // Keep history manageable
    if (this.conversationHistory.length > 10) {
      this.conversationHistory = this.conversationHistory.slice(-10);
    }

    const historyText = this.conversationHistory.join('\n');
    const prompt = `You are a helpful MBA/PGDM tutor. Answer the student's question concisely.
    Conversation history:
    ${historyText}
    
    Tutor:`;

    const answer = await this.generateContent(prompt);
    
    if (answer && !answer.includes('Offline Mode')) {
        this.conversationHistory.push(`Tutor: ${answer}`);
    }
    return answer;
  }

  // === Offline Fallback Methods ===
  
  offlineExplainTopic(topicName, courseName) {
    return `
      <div class="offline-content">
        <h3>Topic Overview: ${topicName}</h3>
        <p>This topic is part of the <strong>${courseName}</strong> syllabus.</p>
        <h4>Study Tips:</h4>
        <ul>
          <li>Review the core definitions in your main textbook.</li>
          <li>Look for recent news articles related to this topic for real-world context.</li>
          <li>Discuss the practical applications with your peers.</li>
        </ul>
        <p><em>(Configure your Gemini API key in settings for AI-generated explanations, case studies, and memory mnemonics.)</em></p>
      </div>
    `;
  }

  offlineGenerateQuiz(courseName, unitName) {
    return [
      {
        question: `Basic concept check for ${courseName} - ${unitName}`,
        options: ["Option A", "Option B", "Option C", "Option D"],
        correctAnswer: 0,
        explanation: "Offline placeholder explanation."
      }
    ];
  }

  offlineGenerateSchedule(remainingTopics, examDate, hoursPerDay) {
    let scheduleHtml = `<div class="offline-schedule"><h3>Offline Study Plan</h3><ul>`;
    const daysLeft = Math.max(1, Math.floor((new Date(examDate) - new Date()) / (1000 * 60 * 60 * 24)));
    const topicsPerDay = Math.ceil(remainingTopics.length / Math.max(1, daysLeft - 1)); // leave last day for revision

    let currentTopicIndex = 0;
    for (let i = 1; i <= daysLeft; i++) {
        if (i === daysLeft) {
            scheduleHtml += `<li><strong>Day ${i} (Day before exam):</strong> Full Revision</li>`;
        } else {
            let dayTopics = remainingTopics.slice(currentTopicIndex, currentTopicIndex + topicsPerDay);
            scheduleHtml += `<li><strong>Day ${i}:</strong> ${dayTopics.length ? dayTopics.join(', ') : 'Catch up / Rest'}</li>`;
            currentTopicIndex += topicsPerDay;
        }
    }
    
    scheduleHtml += `</ul><p><em>(Configure your Gemini API key in settings for an AI-optimized schedule.)</em></p></div>`;
    return scheduleHtml;
  }

  // Utility
  formatResponse(text) {
    // Basic Markdown to HTML parsing
    let html = text
      // Headers
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      // Bold
      .replace(/\*\*(.*)\*\*/gim, '<strong>$1</strong>')
      // Italics
      .replace(/\*(.*)\*/gim, '<em>$1</em>')
      // Bullet lists
      .replace(/^\s*\-\s+(.*)/gim, '<ul><li>$1</li></ul>')
      // Cleanup consecutive ul tags
      .replace(/<\/ul>\n<ul>/gim, '\n')
      // Paragraphs (double line breaks)
      .replace(/\n\n/g, '</p><p>')
      // Single line breaks
      .replace(/\n/g, '<br />');

    return `<div class="ai-response"><p>${html}</p></div>`;
  }

  handleError(error) {
    return `<div class="error">An error occurred: ${error.message}</div>`;
  }
}

window.AIService = AIService;
