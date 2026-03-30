// === Syllable Splitter ===
function splitSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length <= 2) return [clean];

  const isVowel = ch => 'aeiouy'.includes(ch);

  // Mark each character as vowel (V) or consonant (C)
  const chars = clean.split('');
  const pattern = chars.map(ch => isVowel(ch) ? 'V' : 'C');

  // Find split points between syllables
  const splits = [];

  for (let i = 1; i < chars.length - 1; i++) {
    // VC|CV — split between two consonants surrounded by vowels
    if (pattern[i] === 'C' && pattern[i + 1] === 'C' && i > 0 && pattern[i - 1] === 'V') {
      splits.push(i + 1);
      continue;
    }
    // V|CV — single consonant between vowels goes with next vowel
    if (pattern[i] === 'C' && pattern[i - 1] === 'V' && i + 1 < chars.length && pattern[i + 1] === 'V') {
      splits.push(i);
      continue;
    }
  }

  // Also handle VCC|CV (3 consonants: split after 2nd)
  for (let i = 1; i < chars.length - 2; i++) {
    if (pattern[i] === 'C' && pattern[i+1] === 'C' && pattern[i+2] === 'C') {
      const candidate = i + 2;
      if (!splits.includes(candidate) && candidate < chars.length - 1) {
        // Remove any existing split in this zone
        const nearby = splits.findIndex(s => Math.abs(s - candidate) <= 1);
        if (nearby !== -1) splits[nearby] = candidate;
      }
    }
  }

  // Deduplicate and sort
  const uniqueSplits = [...new Set(splits)].sort((a, b) => a - b);

  // Build syllables from split points
  const syllables = [];
  let start = 0;
  for (const sp of uniqueSplits) {
    if (sp > start && sp < chars.length) {
      syllables.push(clean.slice(start, sp));
      start = sp;
    }
  }
  syllables.push(clean.slice(start));

  // Merge any syllable that has no vowel into its neighbor
  const merged = [];
  for (const syl of syllables) {
    const hasVowel = syl.split('').some(ch => isVowel(ch));
    if (!hasVowel && merged.length > 0) {
      merged[merged.length - 1] += syl;
    } else {
      merged.push(syl);
    }
  }

  // If last syllable is just silent "e", merge it back
  if (merged.length > 1) {
    const last = merged[merged.length - 1];
    if (last === 'e' || last === 'le' || last === 'ed') {
      merged[merged.length - 2] += merged.pop();
    }
  }

  // Merge anything too short (1 char) at the edges
  if (merged.length > 1 && merged[0].length === 1) {
    merged[1] = merged[0] + merged[1];
    merged.shift();
  }

  return merged.length ? merged : [clean];
}



// === State ===
const state = {
  currentStory: null,
  currentWordIndex: 0,
  currentSylIndex: 0,
  sylTimer: null,
  words: [],
  isListening: false,
  recognition: null,
  wordsRead: 0,
  wordsSkipped: 0,
  sessionPoints: 0,
  difficulty: 'easy'
};

// === Persistence ===
function loadProgress() {
  const data = localStorage.getItem('readpal_progress');
  return data ? JSON.parse(data) : {
    name: '',
    totalPoints: 0,
    level: 1,
    streak: 0,
    lastReadDate: null,
    storiesCompleted: [],
    totalWordsRead: 0,
    totalSessions: 0,
    badges: []
  };
}

function saveProgress(progress) {
  localStorage.setItem('readpal_progress', JSON.stringify(progress));
}

function getProgress() {
  return loadProgress();
}

// === UI Helpers ===
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(`screen-${id}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.screen === id);
  });
}

function updateHeader() {
  const p = getProgress();
  document.getElementById('total-points').textContent = p.totalPoints;
  document.getElementById('streak').textContent = p.streak;
  document.getElementById('level').textContent = p.level;
}

// === Render Story List ===
function renderStories() {
  const progress = getProgress();
  const list = document.getElementById('story-list');
  const filtered = STORIES.filter(s => s.difficulty === state.difficulty);

  list.innerHTML = filtered.map(story => {
    const completed = progress.storiesCompleted.includes(story.id);
    return `
      <div class="story-card ${completed ? 'completed' : ''}" data-id="${story.id}" role="listitem" tabindex="0">
        <div class="story-emoji">${story.emoji}</div>
        <div class="story-info">
          <h3>${story.title}</h3>
          <p>${story.text.split(' ').length} words · ${story.difficulty}</p>
        </div>
        ${completed ? '<span class="story-badge">✓ Done</span>' : ''}
      </div>
    `;
  }).join('');

  list.querySelectorAll('.story-card').forEach(card => {
    card.addEventListener('click', () => startStory(card.dataset.id));
    card.addEventListener('keydown', e => { if (e.key === 'Enter') startStory(card.dataset.id); });
  });
}

// === Start Story ===
function startStory(storyId) {
  const story = STORIES.find(s => s.id === storyId);
  if (!story) return;

  state.currentStory = story;
  state.currentWordIndex = 0;
  state.currentSylIndex = 0;
  state.wordsRead = 0;
  state.wordsSkipped = 0;
  state.sessionPoints = 0;

  // Parse words
  state.words = story.text.split(/\s+/).map(w => ({
    original: w,
    clean: w.replace(/[^a-zA-Z']/g, '').toLowerCase(),
    status: 'unread' // unread, read, skipped
  }));

  document.getElementById('story-title').textContent = `${story.emoji} ${story.title}`;
  renderStoryText();
  startSyllableCycle();
  showScreen('reading');
  updateProgressBar();
}

function renderStoryText() {
  const container = document.getElementById('story-text');
  container.innerHTML = state.words.map((w, i) => {
    const syllables = splitSyllables(w.clean);
    const classes = ['word'];
    if (i === state.currentWordIndex) classes.push('current');
    if (w.status === 'read') classes.push('read');
    if (w.status === 'skipped') classes.push('skipped');

    // Render syllables inline with dot separators and magnify effect
    const syllableSpans = syllables.map((syl, si) => {
      const dot = si < syllables.length - 1 ? '<span class="syl-dot">·</span>' : '';
      const isActive = i === state.currentWordIndex && si === state.currentSylIndex;
      const activeClass = isActive ? ' syl-active' : '';
      return `<span class="syl${activeClass}">${syl}</span>${dot}`;
    }).join('');

    // Preserve trailing punctuation from original word
    const trailing = w.original.replace(/^[a-zA-Z']+/, '');

    return `<span class="${classes.join(' ')}" data-index="${i}">
      ${syllableSpans}${trailing}
    </span> `;
  }).join('');

  // Click word to hear syllables
  container.querySelectorAll('.word').forEach(el => {
    el.addEventListener('click', () => {
      const idx = parseInt(el.dataset.index);
      speakWord(state.words[idx].original);
    });
  });

  // Scroll current word into view
  const currentEl = container.querySelector('.word.current');
  if (currentEl) {
    currentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function speakWord(word) {
  if ('speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(word);
    utter.rate = 0.8;
    utter.pitch = 1.1;
    speechSynthesis.speak(utter);
  }
}

function updateProgressBar() {
  const total = state.words.length;
  const done = state.words.filter(w => w.status !== 'unread').length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const bar = document.getElementById('reading-progress');
  bar.style.width = pct + '%';
  bar.setAttribute('aria-valuenow', pct);
}

function startSyllableCycle() {
  stopSyllableCycle();
  state.currentSylIndex = 0;
  state.sylTimer = setInterval(() => {
    if (state.currentWordIndex >= state.words.length) {
      stopSyllableCycle();
      return;
    }
    const word = state.words[state.currentWordIndex];
    const sylCount = splitSyllables(word.clean).length;

    state.currentSylIndex = (state.currentSylIndex + 1) % sylCount;

    // Only update the active syllable classes, not full re-render
    const container = document.getElementById('story-text');
    const currentWord = container.querySelector('.word.current');
    if (currentWord) {
      const syls = currentWord.querySelectorAll('.syl');
      syls.forEach((el, i) => {
        el.classList.toggle('syl-active', i === state.currentSylIndex);
      });
    }
  }, 800);
}

function stopSyllableCycle() {
  if (state.sylTimer) {
    clearInterval(state.sylTimer);
    state.sylTimer = null;
  }
}


// === Speech Recognition ===
function initSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    document.getElementById('speech-feedback').textContent = '⚠️ Speech recognition not supported in this browser. Try Chrome!';
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = (event) => {
    const last = event.results[event.results.length - 1];
    const transcript = last[0].transcript.trim().toLowerCase();
    const feedback = document.getElementById('speech-feedback');

    if (last.isFinal) {
      feedback.textContent = `🗣️ I heard: "${transcript}"`;
      checkSpokenWords(transcript);
    } else {
      feedback.textContent = `👂 Listening: "${transcript}"...`;
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech') {
      document.getElementById('speech-feedback').textContent = '🤔 I didn\'t hear anything. Try again!';
    } else if (event.error !== 'aborted') {
      document.getElementById('speech-feedback').textContent = `Oops: ${event.error}. Try again!`;
    }
  };

  recognition.onend = () => {
    // Auto-restart if still in listening mode
    if (state.isListening) {
      try { recognition.start(); } catch(e) { /* already started */ }
    }
  };

  return recognition;
}

function checkSpokenWords(transcript) {
  const spokenWords = transcript.split(/\s+/);

  for (const spoken of spokenWords) {
    if (state.currentWordIndex >= state.words.length) break;

    const target = state.words[state.currentWordIndex];
    const cleanSpoken = spoken.replace(/[^a-z']/g, '');

    if (wordsMatch(cleanSpoken, target.clean)) {
      target.status = 'read';
      state.wordsRead++;
      state.sessionPoints += getWordPoints(target.clean);
      state.currentWordIndex++;
      state.currentSylIndex = 0;
      renderStoryText();
      startSyllableCycle();
      updateProgressBar();

      // Check if story complete
      if (state.currentWordIndex >= state.words.length) {
        finishStory();
        return;
      }
    }
  }
}

function wordsMatch(spoken, target) {
  if (spoken === target) return true;
  // Fuzzy: allow 1 char difference for short words, 2 for longer
  const maxDist = target.length <= 4 ? 1 : 2;
  return levenshtein(spoken, target) <= maxDist;
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
    }
  }
  return dp[m][n];
}

function getWordPoints(word) {
  if (word.length <= 3) return 1;
  if (word.length <= 5) return 2;
  if (word.length <= 7) return 3;
  return 5;
}

function startListening() {
  if (!state.recognition) {
    state.recognition = initSpeechRecognition();
  }
  if (!state.recognition) return;

  state.isListening = true;
  state.recognition.start();

  document.getElementById('btn-listen').classList.add('listening');
  document.getElementById('btn-listen').textContent = '🎤 Listening...';
  document.getElementById('btn-stop').style.display = '';
  document.getElementById('btn-skip').style.display = '';
  document.getElementById('speech-feedback').textContent = '👂 Read the highlighted word out loud!';
}

function stopListening() {
  state.isListening = false;
  if (state.recognition) {
    try { state.recognition.stop(); } catch(e) {}
  }
  stopSyllableCycle();

  document.getElementById('btn-listen').classList.remove('listening');
  document.getElementById('btn-listen').textContent = '🎤 Start Reading';
  document.getElementById('btn-stop').style.display = 'none';
  document.getElementById('btn-skip').style.display = 'none';
  document.getElementById('speech-feedback').textContent = '';
}

function skipWord() {
  if (state.currentWordIndex >= state.words.length) return;
  state.words[state.currentWordIndex].status = 'skipped';
  state.wordsSkipped++;
  state.currentWordIndex++;
  state.currentSylIndex = 0;
  renderStoryText();
  startSyllableCycle();
  updateProgressBar();

  if (state.currentWordIndex >= state.words.length) {
    finishStory();
  }
}

// === Finish Story ===
function finishStory() {
  stopListening();

  const total = state.words.length;
  const accuracy = total > 0 ? Math.round((state.wordsRead / total) * 100) : 0;

  // Bonus points
  if (accuracy === 100) state.sessionPoints += 50;
  else if (accuracy >= 80) state.sessionPoints += 20;

  // Difficulty multiplier
  const multiplier = { easy: 1, medium: 1.5, hard: 2 };
  state.sessionPoints = Math.round(state.sessionPoints * (multiplier[state.currentStory.difficulty] || 1));

  // Update progress
  const progress = getProgress();
  progress.totalPoints += state.sessionPoints;
  progress.totalWordsRead += state.wordsRead;
  progress.totalSessions++;

  if (!progress.storiesCompleted.includes(state.currentStory.id)) {
    progress.storiesCompleted.push(state.currentStory.id);
  }

  // Streak
  const today = new Date().toDateString();
  if (progress.lastReadDate !== today) {
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    progress.streak = progress.lastReadDate === yesterday ? progress.streak + 1 : 1;
    progress.lastReadDate = today;
  }

  // Level up (every 200 points)
  progress.level = Math.floor(progress.totalPoints / 200) + 1;

  // Badges
  checkBadges(progress);

  saveProgress(progress);
  updateHeader();

  // Show complete screen
  const name = progress.name || 'Reader';
  document.getElementById('complete-message').textContent = `Great reading, ${name}!`;
  document.getElementById('earned-points').textContent = state.sessionPoints;
  document.getElementById('words-read').textContent = state.wordsRead;
  document.getElementById('accuracy').textContent = accuracy;

  showScreen('complete');
}

function checkBadges(progress) {
  const badges = progress.badges;
  const add = (id) => { if (!badges.includes(id)) badges.push(id); };

  if (progress.totalSessions >= 1) add('first-story');
  if (progress.totalSessions >= 5) add('bookworm');
  if (progress.totalSessions >= 20) add('super-reader');
  if (progress.streak >= 3) add('streak-3');
  if (progress.streak >= 7) add('streak-7');
  if (progress.totalWordsRead >= 100) add('100-words');
  if (progress.totalWordsRead >= 500) add('500-words');
  if (progress.level >= 5) add('level-5');
  if (progress.storiesCompleted.length >= STORIES.length) add('all-stories');
}

// === Progress Screen ===
function renderProgress() {
  const p = getProgress();
  const pointsForNext = ((p.level) * 200) - p.totalPoints;
  const levelProgress = ((p.totalPoints % 200) / 200) * 100;

  const allBadges = [
    { id: 'first-story', icon: '📖', name: 'First Story' },
    { id: 'bookworm', icon: '🐛', name: 'Bookworm (5 stories)' },
    { id: 'super-reader', icon: '🦸', name: 'Super Reader (20 stories)' },
    { id: 'streak-3', icon: '🔥', name: '3-Day Streak' },
    { id: 'streak-7', icon: '⚡', name: '7-Day Streak' },
    { id: '100-words', icon: '💯', name: '100 Words Read' },
    { id: '500-words', icon: '🏅', name: '500 Words Read' },
    { id: 'level-5', icon: '👑', name: 'Level 5' },
    { id: 'all-stories', icon: '🌟', name: 'All Stories Complete' },
  ];

  const container = document.getElementById('progress-content');
  container.innerHTML = `
    <div class="progress-card">
      <h3>📈 Stats</h3>
      <div class="progress-stat"><span>Total Points</span><span>⭐ ${p.totalPoints}</span></div>
      <div class="progress-stat"><span>Level</span><span>🏆 ${p.level}</span></div>
      <div class="progress-stat"><span>Words Read</span><span>📖 ${p.totalWordsRead}</span></div>
      <div class="progress-stat"><span>Stories Done</span><span>✅ ${p.storiesCompleted.length} / ${STORIES.length}</span></div>
      <div class="progress-stat"><span>Sessions</span><span>📚 ${p.totalSessions}</span></div>
      <div class="progress-stat"><span>Day Streak</span><span>🔥 ${p.streak}</span></div>
      <div style="margin-top:12px;font-size:0.85rem;color:var(--text-light)">
        ${pointsForNext > 0 ? `${pointsForNext} points to Level ${p.level + 1}` : ''}
      </div>
      <div class="level-bar-container">
        <div class="level-bar" style="width:${levelProgress}%"></div>
      </div>
    </div>
    <div class="progress-card">
      <h3>🏅 Badges</h3>
      <div class="badges-grid">
        ${allBadges.map(b => `
          <div class="badge ${p.badges.includes(b.id) ? 'earned' : ''}" title="${b.name}">
            ${b.icon}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// === Event Listeners ===
document.addEventListener('DOMContentLoaded', () => {
  const progress = getProgress();

  // Name input
  const nameInput = document.getElementById('reader-name');
  nameInput.value = progress.name || '';
  nameInput.addEventListener('input', () => {
    const p = getProgress();
    p.name = nameInput.value.trim();
    saveProgress(p);
  });

  // Difficulty tabs
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      state.difficulty = tab.dataset.difficulty;
      renderStories();
    });
  });

  // Reading controls
  document.getElementById('btn-listen').addEventListener('click', () => {
    if (state.isListening) stopListening();
    else startListening();
  });
  document.getElementById('btn-stop').addEventListener('click', stopListening);
  document.getElementById('btn-skip').addEventListener('click', skipWord);

  // Back buttons
  document.getElementById('btn-back').addEventListener('click', () => {
    stopListening();
    showScreen('home');
    renderStories();
  });
  document.getElementById('btn-back-progress').addEventListener('click', () => showScreen('home'));

  // Complete screen buttons
  document.getElementById('btn-home').addEventListener('click', () => {
    showScreen('home');
    renderStories();
  });
  document.getElementById('btn-retry').addEventListener('click', () => {
    if (state.currentStory) startStory(state.currentStory.id);
  });

  // Bottom nav
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const screen = btn.dataset.screen;
      if (screen === 'progress') renderProgress();
      if (screen === 'home') renderStories();
      showScreen(screen);
    });
  });

  // Init
  updateHeader();
  renderStories();
});
